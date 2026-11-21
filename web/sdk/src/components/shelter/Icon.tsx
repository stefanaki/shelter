// A lucide icon shown as content (a weather condition), at a size of the type scale. Icons on
// buttons come with IconButton.
import type { LucideIcon } from "lucide-react";
import { cn } from "../../lib/utils";

export type IconSize = "sm" | "md" | "lg" | "xl";
export type IconTone = "default" | "muted";

const SIZE: Record<IconSize, string> = { sm: "h-4 w-4", md: "h-6 w-6", lg: "h-8 w-8", xl: "h-12 w-12" };

/** Decorative unless it has a `label`, which names it to screen readers. */
export function Icon({ icon: Glyph, size = "md", tone = "default", label }: { icon: LucideIcon; size?: IconSize; tone?: IconTone; label?: string }) {
  return (
    <Glyph
      className={cn("shrink-0", SIZE[size], tone === "muted" && "text-muted-foreground")}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
