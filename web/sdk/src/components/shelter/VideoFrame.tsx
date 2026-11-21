// The box a VideoView draws its picture in, and the note over it when there is none.
import type { ReactNode, Ref } from "react";
import { cn } from "../../lib/utils";
import type { StreamMethod } from "../../media/stream";

/** The tallest a picture that takes its own shape may be, in vh. */
const MAX_HEIGHT_VH = 75;

/** A <video> or <img> filling the frame, letterboxed. */
export const PICTURE = "absolute inset-0 h-full w-full object-contain";

export function Frame({
  ref,
  kind,
  ratio,
  fill,
  full = false,
  focused = false,
  method,
  className,
  children,
}: {
  ref: Ref<HTMLDivElement>;
  kind: "live" | "still";
  ratio: number | null;
  fill?: boolean;
  full?: boolean;
  focused?: boolean;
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
      data-full={full || undefined}
      className={cn(
        "relative w-full min-w-0 overflow-hidden rounded-lg bg-background",
        fill && !full && "min-h-24 flex-1",
        // Over a modal dialog, whose body takes no pointer events.
        full && "pointer-events-auto fixed inset-0 z-50 rounded-none",
        // The ring without FOCUS_RING's lift: the picture is too big to zoom.
        focused && "ring-2 ring-ring ring-offset-2 ring-offset-background",
        className,
      )}
      // Chromium 87 has no aspect-ratio: the frame keeps the picture's shape with padding.
      style={full || fill ? undefined : { paddingTop: `${(shape * 100).toFixed(3)}%` }}
    >
      {children}
    </div>
  );
  if (fill) return frame;
  // At most MAX_HEIGHT_VH tall: a wide page (the TV's) would push it past the screen.
  return (
    <div className="mx-auto w-full min-w-0" style={{ maxWidth: `${(MAX_HEIGHT_VH / shape).toFixed(3)}vh` }}>
      {frame}
    </div>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-background p-4 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}
