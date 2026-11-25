// A Phosphor icon shown as content (a weather condition), at a size of the type scale. Icons on
// buttons come with IconButton.
import type { Icon as IconType } from "@phosphor-icons/react";
import { cn } from "../../lib/utils";

type IconSize = "sm" | "md" | "lg" | "xl";
export type IconTone = "default" | "muted" | "info" | "warning" | "destructive";

const SIZE: Record<IconSize, string> = {
  sm: "h-4 w-4",
  md: "h-6 w-6",
  lg: "h-8 w-8",
  xl: "h-12 w-12",
};
const TONE: Record<IconTone, string> = {
  default: "",
  muted: "text-muted-foreground",
  info: "text-info",
  warning: "text-warning",
  destructive: "text-destructive",
};

/** Decorative unless it has a `label`, which names it to screen readers. */
export function Icon({
  icon: Glyph,
  size = "md",
  tone = "default",
  label,
}: {
  icon: IconType;
  size?: IconSize;
  tone?: IconTone;
  label?: string;
}) {
  return (
    <Glyph
      className={cn("shrink-0", SIZE[size], TONE[tone])}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
